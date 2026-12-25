---
title: "允许用户在 PaaS 中直接粘贴 docker-compose.yml 后，我学到了什么"
description: "最初考虑支持自定义 Docker Compose 时，我觉得这事再简单不过了：让用户粘贴一份……"
publishedAt: "2026-11-12"
author: "nitrobase"
category: "engineering"
tags:
  - "docker"
  - "selfhosted"
  - "devops"
  - "security"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Ftrofaslqzhflg25uk97q.png"
featured: false
draft: false
---

最初考虑支持自定义 Docker Compose 时，我觉得这事再简单不过了：

1. 让用户粘贴一份 `docker-compose.yml`；
2. 保存到 VPS 上；
3. 执行 `docker compose up -d`；
4. 开香槟庆祝。🎉

问题在于，一份 Compose 文件远不止是一份容器清单。

它可以挂载宿主机文件系统、加入宿主机网络、访问硬件设备、添加 Linux 内核权限（capabilities）、复用其他应用的网络、暴露任意端口，甚至直接挂载 Docker Socket——而挂载 Docker Socket 基本就等同于接管了整台 Docker 宿主机。

所以真正的工作流绝不能是这样：

```text
Compose file ──────────────────────────► Docker daemon
```

中间必须有一道防线：

```text
Compose file
     │
     ▼
┌──────────────────────────────┐
│ Parse → Normalize → Inspect  │
│ Transform → Resolve → Check  │
└──────────────────────────────┘
     │                    │
     │ accepted           └────► refused with a reason
     ▼
Docker daemon
```

这就是 Nitrobase 中 **Compose 安全策略**背后的由来。

Nitrobase 刚刚发布，目前仍处于 **Beta** 阶段。这套策略并不是容器沙箱，也不能让任意镜像变得可信。它的职责更聚焦：防止一份粘贴进来或来自上游的 Compose 文件，悄无声息地越过 Nitrobase 本应守住的基础设施边界。

## 看起来人畜无害的文件

先看下面这个简化的应用配置：

```yaml
services:
  web:
    image: example/app:latest
    ports:
      - "8080:8080"
    volumes:
      - ./data:/app/data
```

一个服务、一个公网端口、一个本地数据目录，看起来毫无异常。

现在再对比下面这份：

```yaml
services:
  web:
    image: example/app:latest
    privileged: true
    network_mode: host
    volumes:
      - /:/host
      - /var/run/docker.sock:/var/run/docker.sock
```

两份都是合法的 Compose 文件，但后果截然不同。

第二个服务可以看到整个宿主机文件系统、直接与 Docker 通信、绕过常规网络隔离，并以特权模式运行。如果一个平台把这两份文件当成同样普通的输入来处理，就等于把整台服务器的安全交给了随便粘贴进来的某份 Compose 文件。

## 我的底线规则：自定义 Compose 没有任何例外

Nitrobase 支持两大类 Compose 来源：

- 官方维护的应用模板；
- 服务器所有者粘贴的自定义文件。

官方维护的模板偶尔确实需要更高权限。遇到这种情况时，模板必须显式声明所需权限并附上原因，部署前以警告形式展示，并要求用户手动确认。

自定义 Compose 则不同，它没有任何隐藏白名单。

其安全豁免区始终为空，因此以下能力一律拒绝：

| Compose 能力 | 为什么必须严格审查 |
|---|---|
| `privileged: true` | 几乎移除了所有容器隔离边界 |
| 挂载 Docker Socket | 让容器直接获得 Docker 守护进程的控制权 |
| `network_mode: host` | 绕过应用自身的隔离网络 |
| 宿主机 PID/IPC/UTS 命名空间 | 暴露宿主机级别的进程或命名空间状态 |
| `cap_add` 与 `devices` | 添加内核特权或直接访问宿主机设备 |
| 应用目录之外的宿主机路径 | 允许一个应用读写无关的宿主机数据 |
| 外部网络与外部数据卷 | 可能跨越应用之间的所有权边界 |

这种限制是有意为之的。一个 PaaS 不可能一边承诺应用隔离，一边又默默放行会破坏隔离的配置。

## 暴露端口应当被转换，而非原样照搬

粘贴进来的 Compose 文件里常常会有：

```yaml
ports:
  - "8080:8080"
```

Nitrobase 会在生成最终的应用 Compose 文件时，移除普通的已发布端口。HTTP 流量会按照配置阶段选定的服务与容器端口，统一经由 Traefik 路由：

```text
Internet
   │
   ▼
Traefik :443
   │  route: app.example.com
   ▼
web:8080 on a private Docker network
```

这样可以避免每个应用在受管域名路由之外，又多出一个不受控的公网入口。

当应用确实需要原始 TCP 端口（例如数据库连接）时，该端口必须显式声明并启用。随后 Nitrobase 会检查保留端口、已被其他应用占用的端口，以及服务器上已经在监听的端口。

这个区分非常有用：

```text
“The Compose file contains a port”
                 ≠
“That port should be exposed on the public host”
```

## 相对路径必须留在应用目录之内

相对路径绑定挂载（bind mount）用起来很方便：

```yaml
volumes:
  - ./config:/app/config:ro
  - ./data:/app/data
```

Nitrobase 会把这类路径牢牢限定在应用自己的目录内。任何试图用 `..` 逃逸的路径都会被拒绝：

```yaml
# refused
volumes:
  - ../../another-app/data:/app/data
```

检查还必须考虑符号链接（symlink）。某条路径从字面上看似乎留在应用目录内，但宿主机上的符号链接可能指向别处。

正因如此，Nitrobase 会执行两轮策略检查：

1. 在部署前针对源 Compose 模型进行检查；
2. 针对 `docker compose config --format json` 完全解析后的模型再次检查，并在服务器上核验实际的绑定源路径。

```text
./data ──► /opt/apps/my-app/data          ✅
./data ──► symlink ──► /etc               ❌
```

当最终路径取决于目标文件系统时，单靠静态文本检查远远不够。

## 保留标签不归应用所有

Traefik 路由依赖于 Docker 标签。如果自定义应用也能随意定义 Nitrobase 所用的保留标签，就可能干扰到其他应用的路由规则。

因此，`traefik.*` 和 `com.docker.*` 等保留命名空间下的标签会被全部剥离。Nitrobase 会根据面板中配置的域名，统一生成自己的路由配置：

```yaml
labels:
  # removed from custom Compose
  - traefik.http.routers.catch-all.rule=HostRegexp(`{host:.+}`)
```

应用依然可以自由使用自己的业务标签，但绝不能染指平台的路由平面。

## 为什么只检查一次 YAML 远远不够

Compose 支持环境变量插值、同一配置项的多种写法，以及会改变文档结构的解析步骤。

例如：

```yaml
volumes:
  - ${DATA_PATH}:/app/data
```

这条挂载是否安全，取决于 `DATA_PATH` 的实际取值，而不是写在 `volumes` 旁边的那几个字。

因此，可靠的检查必须同时审视“意图”和“结果”：

```text
Raw YAML
   │
   ├─► reject unsafe fields and interpolation locations
   │
   ▼
Resolved Compose model
   │
   ├─► verify the final networks, mounts, namespaces and ports
   │
   ▼
Host filesystem checks
```

Nitrobase 会在部署时对 Docker Compose 解析出的 JSON 模型重新跑一遍策略检查。这第二遍绝非多余——它能拦住第一遍静态表示下不易察觉的隐患。

## 策略还会做一些小的运维调整

安全不仅仅是拦截危险权限。

如果一个常驻服务没有配置重启策略，Nitrobase 会自动补上一条，确保 VPS 重启后容器能够恢复运行。而一次性迁移或初始化服务则必须显式声明：

```yaml
restart: "no"
```

否则，原本只打算跑一次的初始化容器就会被反复重启。

部署预览会明确列出所有自动转换项，例如移除的端口、剥离的保留标签，或补充的重启策略。我希望这些改动对用户完全透明，而不是在背地里悄悄改写用户的基础设施。

## 这套策略无法保证什么

这道防线很重要，但它也有明确的边界。

一份通过审查的 Compose 文件依然可能部署出：

- 存在软件漏洞的镜像；
- 会泄露自身密钥的应用；
- 使用弱口令配置的数据库；
- 吃满 CPU 的服务；
- 启动入口会下载并执行不可信代码的镜像。

策略控制的是容器如何与宿主机及平台交互，它无法证明容器内部运行的软件本身是安全的。

```text
Compose policy protects the infrastructure boundary.
Image trust protects the software supply chain.
Application security protects the data and users.
```

它们是相互关联的不同安全层，而不是可以互相替代的承诺。

## 接受自定义 Compose 前的检查清单

在审视这套流程时，我反复核对的始终是下面这些问题：

- 服务能否挂载 Docker Socket？
- 绑定挂载路径能否逃逸出应用目录？
- 它能否加入宿主机网络或其他应用的网络？
- 它能否在未经显式确认的情况下对外发布端口？
- 它能否覆盖平台的路由标签？
- 环境变量插值能否掩盖安全敏感字段的最终取值？
- 执行前是否对解析后的 Compose 模型再次做过检查？
- 所有自动转换项是否都清晰展示给了用户？

这份清单远不如一个“一键部署”按钮那么炫酷，但正是它让那个按钮变得可靠。

## 这项功能试图解决的核心问题

支持自定义 Compose 很有价值，它让用户能够部署尚未收录为官方模板的应用。但没有边界的灵活性，会把 VPS 变成一个用 YAML 写成的共享 root shell。

Nitrobase 的策略试图同时保住两端：

```text
Bring your own application     ✅
Bring arbitrary host control   ❌
```

它目前仍是 Nitrobase Beta 的一部分。Compose 的语法表面积庞大，Docker 也在持续演进，真实世界里千奇百怪的配置文件还会不断暴露出需要更清晰报错或额外校验的场景。

但有一条原则不太会改变：

> 部署平台应当理解自己即将执行的基础设施配置——而不是原封不动丢给 Docker，然后祈祷一切安好。

Nitrobase 源码：[https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
